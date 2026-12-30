import type { ReactNode } from "react";
import "katex/dist/katex.min.css";
import katex from "katex";
import { cn } from "@/lib/cn";
import { classifySection, type SectionKind } from "@/lib/chat-sections";
import { Icon, type IconName } from "@/components/ui/Icon";

// توکن‌های درون‌خطی با اولویت: فرمول (تا * داخل ریاضی خراب نشود)، پررهنگ، کد،
// لینک http/https و ایتالیک. HTML خام هرگز تفسیر نمی‌شود.
const INLINE_TOKEN_SOURCE = [
  "\\$\\$[\\s\\S]+?\\$\\$",
  "\\\\\\[[\\s\\S]+?\\\\\\]",
  "\\\\\\([\\s\\S]+?\\\\\\)",
  "\\$[^$\\n]+?\\$",
  "\\*\\*(?!\\s)[^\\n]*?\\S\\*\\*",
  "`[^`\\n]+`",
  "\\[[^\\]\\n]+\\]\\(https?:\\/\\/[^\\s)]+\\)",
  "\\*(?!\\s)[^*\\n]*?\\S\\*",
].join("|");

function MathSpan({ tex, display }: { tex: string; display: boolean }) {
  let html: string;
  try {
    html = katex.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return (
      <code dir="ltr" className="font-mono">
        {display ? `$$${tex}$$` : `$${tex}$`}
      </code>
    );
  }
  return (
    <span
      dir="ltr"
      className={
        display
          ? "my-1 block overflow-x-auto px-1 py-1 text-center"
          : "mx-0.5 inline-block max-w-full overflow-x-auto px-0.5 align-middle"
      }
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function mathParts(part: string): { tex: string; display: boolean } | null {
  if (part.startsWith("$$") && part.endsWith("$$") && part.length > 4) {
    return { tex: part.slice(2, -2), display: true };
  }
  if (part.startsWith("\\[") && part.endsWith("\\]") && part.length > 4) {
    return { tex: part.slice(2, -2), display: true };
  }
  if (part.startsWith("\\(") && part.endsWith("\\)") && part.length > 4) {
    return { tex: part.slice(2, -2), display: false };
  }
  if (part.startsWith("$") && part.endsWith("$") && part.length > 2) {
    return { tex: part.slice(1, -1), display: false };
  }
  return null;
}

const LINK_TOKEN = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/;

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = new RegExp(INLINE_TOKEN_SOURCE, "g");
  let lastIndex = 0;
  let tokenIndex = 0;
  let match: RegExpExecArray | null;
  const pushPlain = (plain: string) => {
    if (!plain) return;
    nodes.push(<span key={`${keyPrefix}-t-${tokenIndex++}`}>{plain}</span>);
  };

  while ((match = pattern.exec(text)) !== null) {
    pushPlain(text.slice(lastIndex, match.index));
    const token = match[0];
    const key = `${keyPrefix}-i-${tokenIndex++}`;
    const math = mathParts(token);
    if (math) {
      nodes.push(<MathSpan key={key} tex={math.tex} display={math.display} />);
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key} className="font-bold text-text">
          {renderInline(token.slice(2, -2), key)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key}
          dir="ltr"
          className="mx-0.5 inline-block rounded-[6px] border border-border/60 bg-muted px-1.5 py-0.5 font-mono text-[0.85em] leading-6 text-text"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("[")) {
      const link = LINK_TOKEN.exec(token);
      if (link) {
        nodes.push(
          <a
            key={key}
            href={link[2]}
            target="_blank"
            rel="noreferrer noopener"
            className="break-all text-link underline decoration-link/40 underline-offset-2 transition-colors hover:decoration-link"
          >
            {renderInline(link[1] ?? "", key)}
          </a>,
        );
      } else {
        pushPlain(token);
      }
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(<em key={key}>{renderInline(token.slice(1, -1), key)}</em>);
    } else {
      pushPlain(token);
    }
    lastIndex = match.index + token.length;
  }
  pushPlain(text.slice(lastIndex));
  return nodes;
}

// ===== بلوک‌های پایه markdown (جدول طبق قانون GFM: هدر + جداکننده هم‌سلول) =====

const HEADING_PATTERN = /^\s{0,3}(#{1,6})\s+(.+?)\s*$/;
const HR_PATTERN = /^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/;
const QUOTE_PATTERN = /^\s{0,3}>\s?(.*)$/;
const UL_ITEM_PATTERN = /^\s*[-*•]\s+(.+)$/;
const OL_ITEM_PATTERN = /^\s*([0-9۰-۹]+)[.)]\s+(.+)$/;

type CellAlign = "left" | "center" | "right" | undefined;

function splitTableRow(line: string): string[] | null {
  if (!line.includes("|")) return null;
  const placeholder = "\u0001";
  const normalized = line.trim().replace(/\\\|/g, placeholder);
  const withoutEdges = normalized.replace(/^\|/, "").replace(/\|$/, "");
  return withoutEdges.split("|").map((cell) => cell.trim().replaceAll(placeholder, "|"));
}

function parseDelimiterRow(line: string): CellAlign[] | null {
  const cells = splitTableRow(line);
  if (!cells || cells.length === 0) return null;
  const aligns: CellAlign[] = [];
  for (const cell of cells) {
    if (!/^:?-{1,}:?$/.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    aligns.push(left && right ? "center" : right ? "right" : left ? "left" : undefined);
  }
  return aligns;
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  if (
    HEADING_PATTERN.test(line) ||
    HR_PATTERN.test(line) ||
    QUOTE_PATTERN.test(line) ||
    UL_ITEM_PATTERN.test(line) ||
    OL_ITEM_PATTERN.test(line)
  ) {
    return true;
  }
  const header = splitTableRow(line);
  const delimiter = index + 1 < lines.length ? parseDelimiterRow(lines[index + 1] ?? "") : null;
  return header !== null && delimiter !== null && header.length === delimiter.length;
}

function renderTable(header: string[], aligns: CellAlign[], rows: string[][], key: string): ReactNode {
  const cellTextAlign = (align: CellAlign) =>
    align === "center" ? "center" : align === "right" ? "right" : align === "left" ? "left" : undefined;
  return (
    <div key={key} className="overflow-x-auto rounded-[14px] border border-border/80">
      <table className="w-full border-collapse text-start text-[13px] leading-6">
        <thead className="bg-muted/80">
          <tr>
            {header.map((cell, column) => (
              <th
                key={column}
                style={{ textAlign: cellTextAlign(aligns[column]) }}
                className="border-b border-border/80 px-3 py-2 text-start font-bold text-text"
              >
                {renderInline(cell, `${key}-h-${column}`)}
              </th>
            ))}
          </tr>
        </thead>
        {rows.length > 0 ? (
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-t border-border/60 first:border-t-0">
                {header.map((_, column) => (
                  <td
                    key={column}
                    style={{ textAlign: cellTextAlign(aligns[column]) }}
                    className="px-3 py-2 align-top text-text"
                  >
                    {renderInline(row[column] ?? "", `${key}-r${rowIndex}-${column}`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ) : null}
      </table>
    </div>
  );
}

// ===== بخش‌های ساختاریافته: مثال، نکته، جواب نهایی، مراحل حل =====

type CalloutKind = Exclude<SectionKind, "generic">;

const CALLOUT_STYLES: Record<CalloutKind, { wrapper: string; iconBox: string; icon: IconName; body: string }> = {
  answer: {
    wrapper: "border-primary/30 bg-primary-soft/55",
    iconBox: "bg-gradient-to-br from-primary to-iris text-white shadow-glow",
    icon: "check",
    body: "text-text",
  },
  tip: {
    wrapper: "border-accent/30 bg-gold-soft/70",
    iconBox: "border border-accent/25 bg-accent/15 text-accent",
    icon: "bulb",
    body: "text-text",
  },
  example: {
    wrapper: "border-aqua/30 bg-aqua-soft/60",
    iconBox: "border border-aqua/25 bg-aqua/15 text-aqua",
    icon: "layers",
    body: "text-text",
  },
  steps: {
    wrapper: "border-border/80 bg-surface-2/55",
    iconBox: "border border-border bg-surface text-link",
    icon: "target",
    body: "text-text",
  },
  problem: {
    wrapper: "border-border/80 bg-surface-2/40",
    iconBox: "border border-border bg-surface text-text-muted",
    icon: "edit",
    body: "text-text",
  },
};

interface SectionHeading {
  level: number;
  title: string;
}

function parseHeading(line: string): SectionHeading | null {
  const match = HEADING_PATTERN.exec(line);
  if (!match) return null;
  return { level: match[1]?.length ?? 3, title: match[2] ?? "" };
}

/** بدنهٔ یک تیتر را تا تیتر بعدی هم‌سطح یا بالاتر جمع می‌کند (برای کارت‌های مثال/نکته/جواب). */
function collectSectionBody(
  lines: string[],
  startIndex: number,
  level: number,
): { body: string[]; nextIndex: number } {
  const body: string[] = [];
  let index = startIndex;
  while (index < lines.length) {
    const nextHeading = parseHeading(lines[index] ?? "");
    if (nextHeading && nextHeading.level <= level) break;
    body.push(lines[index] ?? "");
    index += 1;
  }
  return { body, nextIndex: index };
}

function renderHeading(level: number, title: string, key: string): ReactNode {
  const large = level <= 2;
  return (
    <div
      key={key}
      role="heading"
      aria-level={Math.min(6, level)}
      className={cn(
        "flex items-center gap-2 text-text",
        large ? "text-[15px] font-extrabold sm:text-base" : "text-[13.5px] font-extrabold sm:text-sm",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "w-1 shrink-0 rounded-full bg-gradient-to-b from-primary to-iris",
          large ? "h-4" : "h-3.5",
        )}
      />
      <span className="min-w-0">{renderInline(title, key)}</span>
    </div>
  );
}

function renderCallout(
  kind: CalloutKind,
  level: number,
  title: string,
  body: string[],
  key: string,
  keyPrefix: string,
): ReactNode {
  const style = CALLOUT_STYLES[kind];
  return (
    <section key={key} className={cn("rounded-[16px] border p-3.5 sm:p-4", style.wrapper)}>
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden
          className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-[8px]", style.iconBox)}
        >
          <Icon name={style.icon} size={13} />
        </span>
        <div
          role="heading"
          aria-level={Math.min(6, level)}
          className="min-w-0 text-[13px] font-extrabold leading-6 text-text sm:text-sm"
        >
          {renderInline(title, `${keyPrefix}-callout-title`)}
        </div>
      </div>
      <div className={cn("mt-2.5 space-y-2.5 text-[13px] leading-7 sm:text-[13.5px]", style.body)}>
        {renderBlocks(body.join("\n"), `${keyPrefix}-callout`)}
      </div>
    </section>
  );
}

function renderBlocks(segment: string, keyPrefix: string): ReactNode[] {
  const lines = segment.split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  let blockNumber = 0;
  const nextKey = () => `${keyPrefix}-block-${blockNumber++}`;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.trim().length === 0) {
      index += 1;
      continue;
    }

    const heading = parseHeading(line);
    if (heading) {
      const kind = classifySection(heading.title);
      if (kind !== "generic") {
        const { body, nextIndex } = collectSectionBody(lines, index + 1, heading.level);
        if (body.some((entry) => entry.trim().length > 0)) {
          const key = nextKey();
          blocks.push(renderCallout(kind, heading.level, heading.title, body, key, `${key}-c`));
          index = nextIndex;
          continue;
        }
      }
      blocks.push(renderHeading(heading.level, heading.title, nextKey()));
      index += 1;
      continue;
    }

    if (HR_PATTERN.test(line)) {
      blocks.push(<hr key={nextKey()} className="border-border/70" />);
      index += 1;
      continue;
    }

    if (QUOTE_PATTERN.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length) {
        const match = QUOTE_PATTERN.exec(lines[index] ?? "");
        if (!match) break;
        quoteLines.push(match[1] ?? "");
        index += 1;
      }
      blocks.push(
        <blockquote
          key={nextKey()}
          className="whitespace-pre-wrap rounded-e-[12px] border-s-[3px] border-primary/50 bg-primary-soft/30 px-3 py-2 text-text-muted"
        >
          {renderInline(quoteLines.join("\n"), `${keyPrefix}-q`)}
        </blockquote>,
      );
      continue;
    }

    if (UL_ITEM_PATTERN.test(line)) {
      const items: string[] = [];
      while (index < lines.length) {
        const match = UL_ITEM_PATTERN.exec(lines[index] ?? "");
        if (!match) break;
        items.push(match[1] ?? "");
        index += 1;
      }
      blocks.push(
        <ul key={nextKey()} className="space-y-1.5">
          {items.map((item, itemIndex) => (
            <li key={itemIndex} className="flex items-start gap-2.5">
              <span
                aria-hidden
                className="mt-[0.72em] h-1.5 w-1.5 shrink-0 rounded-full bg-primary/70"
              />
              <span className="min-w-0 flex-1 leading-7">
                {renderInline(item, `${keyPrefix}-ul-${itemIndex}`)}
              </span>
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    const olFirst = OL_ITEM_PATTERN.exec(line);
    if (olFirst) {
      const items: Array<{ marker: string; text: string }> = [];
      while (index < lines.length) {
        const match = OL_ITEM_PATTERN.exec(lines[index] ?? "");
        if (!match) break;
        items.push({ marker: match[1] ?? "", text: match[2] ?? "" });
        index += 1;
      }
      blocks.push(
        <ol key={nextKey()} className="space-y-2">
          {items.map((item, itemIndex) => (
            <li key={itemIndex} className="flex items-start gap-2.5">
              <span
                aria-hidden
                className="mt-1 grid h-5 min-w-5 shrink-0 place-items-center rounded-full border border-primary/20 bg-primary-soft px-1 text-[10px] font-extrabold tabular-nums text-link"
              >
                {item.marker}
              </span>
              <span className="min-w-0 flex-1 leading-7">
                {renderInline(item.text, `${keyPrefix}-ol-${itemIndex}`)}
              </span>
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    const header = splitTableRow(line);
    const delimiter =
      index + 1 < lines.length ? parseDelimiterRow(lines[index + 1] ?? "") : null;
    if (header && delimiter && header.length === delimiter.length) {
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length) {
        const rowLine = lines[index] ?? "";
        if (rowLine.trim().length === 0 || !rowLine.includes("|") || isBlockStart(lines, index)) break;
        const cells = splitTableRow(rowLine);
        if (!cells) break;
        rows.push(header.map((_, column) => cells[column] ?? ""));
        index += 1;
      }
      blocks.push(renderTable(header, delimiter, rows, nextKey()));
      continue;
    }

    const paragraphLines: string[] = [line];
    index += 1;
    while (index < lines.length) {
      const nextLine = lines[index] ?? "";
      if (nextLine.trim().length === 0 || isBlockStart(lines, index)) break;
      paragraphLines.push(nextLine);
      index += 1;
    }
    blocks.push(
      <div key={nextKey()} className="whitespace-pre-wrap break-words leading-7">
        {renderInline(paragraphLines.join("\n"), `${keyPrefix}-p`)}
      </div>,
    );
  }
  return blocks;
}

/**
 * رندر امن متن پاسخ (بدون HTML خام): پاراگراف، تیتر، فهرست، نقل‌قول، جداکننده،
 * جدول GFM، کارت‌های ساختاریافتهٔ مثال/نکته/جواب نهایی/مراحل حل، **پررهنگ**،
 * *ایتالیک*، `کد`، بلوک کد، لینک http/https و فرمول LaTeX با KaTeX.
 * همهٔ بلوک‌ها فقط از متن واقعی پاسخ مدل ساخته می‌شوند.
 */
export function RichText({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  const segments = content.split("```");

  return (
    <div className={cn("space-y-2.5 text-sm leading-7 text-text", className)}>
      {segments.map((segment, index) => {
        if (index % 2 === 1) {
          const lines = segment.replace(/^\n/, "").split("\n");
          const firstLine = (lines[0] ?? "").trim();
          const hasLanguage = /^[a-z0-9+#._-]+$/i.test(firstLine);
          const code = (hasLanguage ? lines.slice(1) : lines)
            .join("\n")
            .replace(/\n$/, "");
          return (
            <div
              key={index}
              className="overflow-hidden rounded-[14px] border border-border/80 bg-muted"
            >
              {hasLanguage ? (
                <div
                  dir="ltr"
                  className="flex items-center justify-between border-b border-border/70 bg-surface-2/60 px-3 py-1.5 text-start font-mono text-[10px] font-semibold uppercase tracking-wider text-text-muted"
                >
                  {firstLine}
                </div>
              ) : null}
              <pre
                dir="ltr"
                className="overflow-x-auto p-3.5 text-start font-mono text-xs leading-6 text-text"
              >
                <code>{code}</code>
              </pre>
            </div>
          );
        }
        if (segment.trim().length === 0) return null;
        return (
          <div key={index} className="space-y-2.5">
            {renderBlocks(segment, `segment-${index}`)}
          </div>
        );
      })}
    </div>
  );
}
